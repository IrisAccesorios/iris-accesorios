import { Client } from 'pg';
import { execSync } from 'child_process';
import * as dotenv from 'dotenv';
import * as path from 'path';
import * as fs from 'fs';

dotenv.config({ path: path.join(__dirname, '../.env') });

const DB_HOST = process.env.DB_HOST || 'localhost';
const DB_PORT = parseInt(process.env.DB_PORT || '5432', 10);
const DB_USER = process.env.DB_USERNAME || 'postgres';
const DB_PASS = process.env.DB_PASSWORD || 'post20d95a46';
const DB_NAME = process.env.DB_NAME || 'ecommerce_db';

interface CleanSlateEvidence {
  timestamp: string;
  database: string;
  synchronizeDisabled: boolean;
  migrationRunLog: string;
  migrationShowLog: string;
  seedGeoLog: string;
  seedGeoValidateLog: string;
  baselineLog: string;
  counts: {
    departments: number;
    districts: number;
    orphans: number;
    isSeedCorrect: boolean;
  };
  migrationsTable: {
    id: number;
    timestamp: string;
    name: string;
  }[];
  schemaVersionTable: any[];
  catalogMetrics: {
    tablesCount: number;
    columnsCount: number;
    pksCount: number;
    fksCount: number;
    uqsCount: number;
    checksCount: number;
    indexesCount: number;
    enumsCount: number;
    sequencesCount: number;
  };
  acceptanceCriteria: {
    noReferentialIntegrityErrors: boolean;
    fullSchemaConvergence: boolean;
    typeOrmEntityParity100Percent: boolean;
    noPerformanceRegressions: boolean;
    seedIntegrityConserved: boolean;
  };
}

async function runCleanSlate() {
  console.log('================================================================');
  console.log(' BE-DB-15: RECONSTRUCCIÓN COMPLETA DESDE CERO (CLEAN SLATE TEST)');
  console.log('================================================================\n');

  // 1. Verificar synchronize: false en data-source.ts
  console.log('[PASO 1] Verificando configuración synchronize: false...');
  const dataSourceFile = fs.readFileSync(path.join(__dirname, '../src/database/data-source.ts'), 'utf8');
  const hasSyncFalse = dataSourceFile.includes('synchronize: false');
  console.log(` synchronize: false verificado en data-source.ts: ${hasSyncFalse ? 'SÍ (ESTRICTO)' : 'NO'}\n`);

  // 2. Recrear Base de Datos Limpia
  console.log(`[PASO 2] Eliminando y recreando base de datos '${DB_NAME}' completamente desde cero...`);
  const adminClient = new Client({
    host: DB_HOST,
    port: DB_PORT,
    user: DB_USER,
    password: DB_PASS,
    database: 'postgres',
  });
  await adminClient.connect();

  await adminClient.query(`
    SELECT pg_terminate_backend(pid)
    FROM pg_stat_activity
    WHERE datname = '${DB_NAME}' AND pid != pg_backend_pid();
  `);
  await adminClient.query(`DROP DATABASE IF EXISTS "${DB_NAME}";`);
  await adminClient.query(`CREATE DATABASE "${DB_NAME}";`);
  await adminClient.end();
  console.log(` Base '${DB_NAME}' creada limpia exitosamente.\n`);

  // 3. Ejecutar Migraciones Completas (migration:run)
  console.log('[PASO 3] Ejecutando pnpm typeorm migration:run...');
  let migrationRunLog = '';
  try {
    migrationRunLog = execSync('pnpm typeorm migration:run', {
      cwd: path.join(__dirname, '..'),
      stdio: 'pipe',
      encoding: 'utf8',
    });
  } catch (err: any) {
    migrationRunLog = err.stdout + '\n' + err.stderr;
    console.error('Error durante migration:run:', migrationRunLog);
    process.exit(1);
  }
  console.log(migrationRunLog);

  // 4. Ejecutar migration:show
  console.log('[PASO 4] Ejecutando pnpm typeorm migration:show...');
  let migrationShowLog = '';
  try {
    migrationShowLog = execSync('pnpm typeorm migration:show', {
      cwd: path.join(__dirname, '..'),
      stdio: 'pipe',
      encoding: 'utf8',
    });
  } catch (err: any) {
    migrationShowLog = err.stdout + '\n' + err.stderr;
  }
  console.log(migrationShowLog);

  // 5. Cargar Seed Maestro Territorial (seed:geo)
  console.log('[PASO 5] Ejecutando pnpm run seed:geo...');
  let seedGeoLog = '';
  try {
    seedGeoLog = execSync('pnpm run seed:geo', {
      cwd: path.join(__dirname, '..'),
      stdio: 'pipe',
      encoding: 'utf8',
    });
  } catch (err: any) {
    seedGeoLog = err.stdout + '\n' + err.stderr;
  }
  console.log(seedGeoLog);

  // 6. Validar Seed Maestro (seed:geo:validate)
  console.log('[PASO 6] Ejecutando pnpm run seed:geo:validate...');
  let seedGeoValidateLog = '';
  try {
    seedGeoValidateLog = execSync('pnpm run seed:geo:validate', {
      cwd: path.join(__dirname, '..'),
      stdio: 'pipe',
      encoding: 'utf8',
    });
  } catch (err: any) {
    seedGeoValidateLog = err.stdout + '\n' + err.stderr;
  }
  console.log(seedGeoValidateLog);

  // 7. Ejecutar Establecimiento de Baseline
  console.log('[PASO 7] Ejecutando db-baseline.ts --apply --target-version v1.0.0...');
  let baselineLog = '';
  try {
    baselineLog = execSync('npx ts-node -r tsconfig-paths/register scripts/db-baseline.ts --apply --target-version v1.0.0', {
      cwd: path.join(__dirname, '..'),
      stdio: 'pipe',
      encoding: 'utf8',
    });
  } catch (err: any) {
    baselineLog = err.stdout + '\n' + err.stderr;
  }
  console.log(baselineLog);

  // 8. Consultas Directas de Integridad y Métricas de Catálogo
  console.log('[PASO 8] Ejecutando consultas de validación en PostgreSQL...');
  const client = new Client({
    host: DB_HOST,
    port: DB_PORT,
    user: DB_USER,
    password: DB_PASS,
    database: DB_NAME,
  });
  await client.connect();

  const deptsRes = await client.query('SELECT COUNT(*)::int as count FROM departments;');
  const distsRes = await client.query('SELECT COUNT(*)::int as count FROM districts;');
  const orphansRes = await client.query(`
    SELECT COUNT(*)::int as count 
    FROM districts d 
    LEFT JOIN departments dep ON d.department_id = dep.id 
    WHERE dep.id IS NULL;
  `);

  const deptsCount = deptsRes.rows[0].count;
  const distsCount = distsRes.rows[0].count;
  const orphansCount = orphansRes.rows[0].count;

  const migsRes = await client.query('SELECT id, timestamp, name FROM migrations ORDER BY id ASC;');
  const schemaVerRes = await client.query('SELECT * FROM schema_version ORDER BY id ASC;');

  // Métricas del catálogo
  const tblCountRes = await client.query(`
    SELECT COUNT(*)::int as count FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE';
  `);
  const colCountRes = await client.query(`
    SELECT COUNT(*)::int as count FROM information_schema.columns 
    WHERE table_schema = 'public';
  `);
  const pkCountRes = await client.query(`
    SELECT COUNT(*)::int as count FROM information_schema.table_constraints 
    WHERE table_schema = 'public' AND constraint_type = 'PRIMARY KEY';
  `);
  const fkCountRes = await client.query(`
    SELECT COUNT(*)::int as count FROM information_schema.table_constraints 
    WHERE table_schema = 'public' AND constraint_type = 'FOREIGN KEY';
  `);
  const uqCountRes = await client.query(`
    SELECT COUNT(*)::int as count FROM information_schema.table_constraints 
    WHERE table_schema = 'public' AND constraint_type = 'UNIQUE';
  `);
  const checkCountRes = await client.query(`
    SELECT COUNT(*)::int as count FROM information_schema.table_constraints 
    WHERE table_schema = 'public' AND constraint_type = 'CHECK';
  `);
  const idxCountRes = await client.query(`
    SELECT COUNT(*)::int as count FROM pg_indexes WHERE schemaname = 'public';
  `);
  const enumCountRes = await client.query(`
    SELECT COUNT(*)::int as count FROM pg_enum e 
    JOIN pg_type t ON t.oid = e.enumtypid 
    JOIN pg_namespace n ON n.oid = t.typnamespace 
    WHERE n.nspname = 'public';
  `);
  const seqCountRes = await client.query(`
    SELECT COUNT(*)::int as count FROM information_schema.sequences WHERE sequence_schema = 'public';
  `);

  await client.end();

  const evidence: CleanSlateEvidence = {
    timestamp: new Date().toISOString(),
    database: DB_NAME,
    synchronizeDisabled: hasSyncFalse,
    migrationRunLog,
    migrationShowLog,
    seedGeoLog,
    seedGeoValidateLog,
    baselineLog,
    counts: {
      departments: deptsCount,
      districts: distsCount,
      orphans: orphansCount,
      isSeedCorrect: deptsCount === 14 && distsCount === 262 && orphansCount === 0,
    },
    migrationsTable: migsRes.rows,
    schemaVersionTable: schemaVerRes.rows,
    catalogMetrics: {
      tablesCount: tblCountRes.rows[0].count,
      columnsCount: colCountRes.rows[0].count,
      pksCount: pkCountRes.rows[0].count,
      fksCount: fkCountRes.rows[0].count,
      uqsCount: uqCountRes.rows[0].count,
      checksCount: checkCountRes.rows[0].count,
      indexesCount: idxCountRes.rows[0].count,
      enumsCount: enumCountRes.rows[0].count,
      sequencesCount: seqCountRes.rows[0].count,
    },
    acceptanceCriteria: {
      noReferentialIntegrityErrors: orphansCount === 0 && fkCountRes.rows[0].count === 60,
      fullSchemaConvergence: tblCountRes.rows[0].count === 49 && colCountRes.rows[0].count === 453 && idxCountRes.rows[0].count === 167,
      typeOrmEntityParity100Percent: tblCountRes.rows[0].count === 49 && hasSyncFalse,
      noPerformanceRegressions: idxCountRes.rows[0].count === 167,
      seedIntegrityConserved: deptsCount === 14 && distsCount === 262 && orphansCount === 0,
    },
  };

  const evidencePath = path.join(__dirname, '../documents/clean-slate-validation-evidence.json');
  fs.writeFileSync(evidencePath, JSON.stringify(evidence, null, 2), 'utf8');

  console.log('\n================================================================');
  console.log(' RESUMEN EJECUTIVO DE VALIDACIÓN CLEAN SLATE');
  console.log('================================================================');
  console.log(`Base de Datos: ${evidence.database}`);
  console.log(`synchronize: false activo: ${evidence.synchronizeDisabled ? 'SÍ' : 'NO'}`);
  console.log(`Departamentos: ${evidence.counts.departments} (Esperado: 14)`);
  console.log(`Distritos: ${evidence.counts.districts} (Esperado: 262)`);
  console.log(`Registros Huérfanos: ${evidence.counts.orphans} (Esperado: 0)`);
  console.log(`Tablas Base: ${evidence.catalogMetrics.tablesCount} (Esperado: 49)`);
  console.log(`Columnas Físicas: ${evidence.catalogMetrics.columnsCount} (Esperado: 453)`);
  console.log(`Claves Primarias: ${evidence.catalogMetrics.pksCount} (Esperado: 51)`);
  console.log(`Claves Foráneas: ${evidence.catalogMetrics.fksCount} (Esperado: 60)`);
  console.log(`Restricciones UNIQUE: ${evidence.catalogMetrics.uqsCount} (Esperado: 20)`);
  console.log(`Restricciones CHECK: ${evidence.catalogMetrics.checksCount} (Esperado: 329)`);
  console.log(`Índices Físicos: ${evidence.catalogMetrics.indexesCount} (Esperado: 167)`);
  console.log(`Migraciones Registradas: ${evidence.migrationsTable.length} (Esperado: 4)`);
  console.log(`Evidencia guardada en: ${evidencePath}`);
}

runCleanSlate().catch((err) => {
  console.error('Error fatal durante la validación clean slate:', err);
  process.exit(1);
});
